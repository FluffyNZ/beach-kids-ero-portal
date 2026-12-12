"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getTaskById } from "@/lib/data/actions";
import { isIsoDate } from "@/lib/tasks/dates";
import { MAX_PHOTOS_PER_TASK, QUICK_TITLE_LIMIT, TASK_PHOTO_BUCKET, TASK_PHOTO_TYPES, isUuid, quickTaskError } from "@/lib/tasks/quick";
import type { TaskRow } from "@/lib/tasks/types";
import type { ActionPriority } from "@/lib/supabase/database.types";
import { taskCategoryOf } from "@/lib/tasks/organise";

// Quick Task Inbox (migration 0086). Tasks are rows in the existing `actions`
// table, visible to everyone signed in (as before). Photos are in the private
// task-photos bucket and are only ever read through /api/tasks/photos/[id],
// which checks the reader can see the task.
//
// A photo is uploaded from the device first; the task is only saved (and
// only reported as saved) once that upload has succeeded. Saving again with
// the same client key returns the same task, so a retry never duplicates.

export type PhotoUpload = {
  path: string;
  thumbPath: string | null;
  mimeType: string;
  fileSize: number | null;
  width: number | null;
  height: number | null;
  capturedAt: string | null;
};

export type QuickTaskResult = { success: true; task: TaskRow } | { success: false; error: string };
export type SimpleResult = { success: true } | { success: false; error: string };

async function currentUserId(): Promise<string | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

function revalidateTasks() {
  revalidatePath("/tasks");
  revalidatePath("/dashboard");
}

function cleanPhotos(photos: PhotoUpload[] | undefined, userId: string, folder: string): PhotoUpload[] | string {
  const list = (photos ?? []).slice(0, MAX_PHOTOS_PER_TASK + 1);
  if (list.length > MAX_PHOTOS_PER_TASK) return `Up to ${MAX_PHOTOS_PER_TASK} photos per task.`;
  const prefix = `${userId}/${folder}/`;
  for (const p of list) {
    if (typeof p?.path !== "string" || !p.path.startsWith(prefix) || p.path.includes("..")) return "That photo couldn't be attached. Remove it and add it again.";
    if (p.thumbPath && (!p.thumbPath.startsWith(prefix) || p.thumbPath.includes(".."))) return "That photo couldn't be attached. Remove it and add it again.";
    if (!(TASK_PHOTO_TYPES as readonly string[]).includes(p.mimeType)) return "Photos must be JPG, PNG, WebP or HEIC.";
  }
  return list;
}

const capturedOk = (s: string | null) => {
  if (!s) return null;
  const t = Date.parse(s);
  if (!Number.isFinite(t) || t < Date.parse("2000-01-01")) return null;
  return new Date(Math.min(t, Date.now())).toISOString();
};

/** Saves a captured task — text, photos or both — into the Inbox. */
export async function createQuickTask(clientKey: string, title: string, photos: PhotoUpload[] = []): Promise<QuickTaskResult> {
  const userId = await currentUserId();
  if (!userId) return { success: false, error: "You've been signed out. Sign in again — your task is still here." };
  if (!isUuid(clientKey)) return { success: false, error: "Refresh the page and try again." };
  const t = (title ?? "").replace(/\s+/g, " ").trim();
  if (t.length > QUICK_TITLE_LIMIT) return { success: false, error: `Keep it under ${QUICK_TITLE_LIMIT} characters.` };
  const list = cleanPhotos(photos, userId, clientKey);
  if (typeof list === "string") return { success: false, error: list };
  if (!t && !list.length) return { success: false, error: "Type what needs doing, or add a photo." };

  const supabase = createClient();
  const { data, error } = await (supabase as any).rpc("create_quick_task", {
    p_client_key: clientKey,
    p_title: t,
    p_photos: list.map((p) => ({
      path: p.path,
      thumb_path: p.thumbPath ?? "",
      mime_type: p.mimeType,
      file_size: p.fileSize ? String(Math.round(p.fileSize)) : "",
      width: p.width ? String(Math.round(p.width)) : "",
      height: p.height ? String(Math.round(p.height)) : "",
      captured_at: capturedOk(p.capturedAt) ?? "",
    })),
  });
  if (error || !data) return { success: false, error: quickTaskError(error?.message, "Not saved — check your connection and try again. Your task is still here.") };
  const task = await getTaskById(String(data));
  if (!task) return { success: false, error: "Saved, but it couldn't be shown. Refresh the page." };
  revalidateTasks();
  return { success: true, task };
}

export type OrganiseInput = {
  title: string;
  notes: string;
  assignedStaffId: string | null;
  roomId: string | null;
  area: string;
  dueDate: string | null;
  /** Migration 0097. Left unchanged when not given. */
  category?: string | null;
  /** Left unchanged when not given. */
  priority?: ActionPriority;
};

/** Rename, notes, who it's assigned to, where, and when it's due. All optional except a title. */
export async function organiseTask(taskId: string, input: OrganiseInput): Promise<QuickTaskResult> {
  if (!(await currentUserId())) return { success: false, error: "You've been signed out. Sign in again to save." };
  const title = (input.title ?? "").replace(/\s+/g, " ").trim();
  if (!title) return { success: false, error: "Give the task a name." };
  if (title.length > QUICK_TITLE_LIMIT) return { success: false, error: `Keep the name under ${QUICK_TITLE_LIMIT} characters.` };
  const notes = (input.notes ?? "").trim();
  if (notes.length > 4000) return { success: false, error: "Keep notes under 4,000 characters." };
  const area = (input.area ?? "").replace(/\s+/g, " ").trim();
  if (area.length > 80) return { success: false, error: "Keep the area under 80 characters." };
  if (input.dueDate && !isIsoDate(input.dueDate)) return { success: false, error: "Enter a valid due date." };
  if (input.category && !taskCategoryOf(input.category)) return { success: false, error: "Choose a category from the list." };
  if (input.priority !== undefined && !["low", "medium", "high", "critical"].includes(input.priority)) return { success: false, error: "Choose a priority from the list." };

  const supabase = createClient();
  const { data: row } = await supabase.from("actions").select("id, criterion_id, status").eq("id", taskId).maybeSingle();
  if (!row) return { success: false, error: "This task no longer exists. Refresh to see the current list." };
  if ((row as any).criterion_id) return { success: false, error: "ERO follow-ups are edited with Edit." };

  let staffName = "";
  if (input.assignedStaffId) {
    const { data: st } = await supabase.from("staff").select("id, full_name").eq("id", input.assignedStaffId).maybeSingle();
    if (!st) return { success: false, error: "That staff member couldn't be found. Refresh and choose again." };
    staffName = (st as any).full_name;
  }
  if (input.roomId) {
    const { data: room } = await supabase.from("roster_rooms").select("id").eq("id", input.roomId).maybeSingle();
    if (!room) return { success: false, error: "That room couldn't be found. Refresh and choose again." };
  }

  const changes: Record<string, unknown> = {
    description: title,
    notes: notes || null,
    assigned_staff_id: input.assignedStaffId || null,
    // Keeps "Responsible" readable everywhere tasks are listed.
    responsible_person: staffName,
    room_id: input.roomId || null,
    area: input.roomId ? null : area || null,
    due_date: input.dueDate || null,
  };
  if (input.priority !== undefined) changes.priority = input.priority;
  if (input.category !== undefined) changes.category = taskCategoryOf(input.category);
  let { error } = await (supabase.from("actions") as any).update(changes).eq("id", taskId);
  // Before database update 0097 there's no category to save; keep everything else.
  if (error && "category" in changes && /category/i.test(error.message ?? "") && /column|schema cache|does not exist/i.test(error.message ?? "")) {
    delete changes.category;
    ({ error } = await (supabase.from("actions") as any).update(changes).eq("id", taskId));
  }
  if (error) return { success: false, error: quickTaskError(error.message, "Your changes couldn't be saved. Check your connection and try again.") };
  const task = await getTaskById(taskId);
  revalidateTasks();
  return task ? { success: true, task } : { success: false, error: "Saved — refresh to see it." };
}

/** Takes a task out of the Inbox. It stays open in the main task list; completing is separate. */
export async function moveOutOfInbox(taskId: string): Promise<QuickTaskResult> {
  if (!(await currentUserId())) return { success: false, error: "You've been signed out. Sign in again." };
  const supabase = createClient();
  const { data, error } = await (supabase.from("actions") as any).update({ in_inbox: false }).eq("id", taskId).select("id");
  if (error) return { success: false, error: quickTaskError(error.message, "The task couldn't be moved. Check your connection and try again.") };
  if (!data?.length) return { success: false, error: "This task no longer exists. Refresh to see the current list." };
  const task = await getTaskById(taskId);
  revalidateTasks();
  return task ? { success: true, task } : { success: false, error: "Moved — refresh to see it." };
}

/** Attaches photos already uploaded to {user}/{task id}/… to an existing task. */
export async function addTaskPhotos(taskId: string, photos: PhotoUpload[]): Promise<QuickTaskResult> {
  const userId = await currentUserId();
  if (!userId) return { success: false, error: "You've been signed out. Sign in again — your photo is still here." };
  if (!isUuid(taskId)) return { success: false, error: "Refresh the page and try again." };
  const list = cleanPhotos(photos, userId, taskId);
  if (typeof list === "string") return { success: false, error: list };
  if (!list.length) return { success: false, error: "Choose a photo first." };
  const supabase = createClient();
  const { data: row } = await supabase.from("actions").select("id, status").eq("id", taskId).maybeSingle();
  if (!row) return { success: false, error: "This task no longer exists. Refresh to see the current list." };
  const { data: existing } = await supabase.from("action_photos").select("id").eq("action_id", taskId);
  if ((existing ?? []).length + list.length > MAX_PHOTOS_PER_TASK) return { success: false, error: `Up to ${MAX_PHOTOS_PER_TASK} photos per task.` };
  const { error } = await (supabase.from("action_photos") as any).upsert(
    list.map((p) => ({
      action_id: taskId,
      storage_path: p.path,
      thumb_path: p.thumbPath,
      mime_type: p.mimeType,
      file_size: p.fileSize ? Math.round(p.fileSize) : null,
      width: p.width ? Math.round(p.width) : null,
      height: p.height ? Math.round(p.height) : null,
      captured_at: capturedOk(p.capturedAt),
      created_by: userId,
    })),
    { onConflict: "storage_path", ignoreDuplicates: true }
  );
  if (error) return { success: false, error: quickTaskError(error.message, "The photo couldn't be attached. Check your connection and try again.") };
  const task = await getTaskById(taskId);
  revalidateTasks();
  return task ? { success: true, task } : { success: false, error: "Added — refresh to see it." };
}

/** Removes a photo from an open task (and deletes the file). */
export async function removeTaskPhoto(photoId: string): Promise<QuickTaskResult> {
  if (!(await currentUserId())) return { success: false, error: "You've been signed out. Sign in again." };
  const supabase = createClient();
  const { data: photo } = await supabase.from("action_photos").select("id, action_id, storage_path, thumb_path").eq("id", photoId).maybeSingle();
  if (!photo) return { success: false, error: "That photo has already been removed. Refresh to see the task." };
  const { data: task } = await supabase.from("actions").select("status").eq("id", (photo as any).action_id).maybeSingle();
  if ((task as any)?.status === "completed") return { success: false, error: "Photos on a completed task are kept as a record. Reopen it first." };
  const paths = [(photo as any).storage_path, (photo as any).thumb_path].filter(Boolean);
  // Remove the files while the photo still links them to the task (that link is what allows it).
  await supabase.storage.from(TASK_PHOTO_BUCKET).remove(paths);
  const { error } = await supabase.from("action_photos").delete().eq("id", photoId);
  if (error) return { success: false, error: "The photo couldn't be removed. Check your connection and try again." };
  const updated = await getTaskById((photo as any).action_id);
  revalidateTasks();
  return updated ? { success: true, task: updated } : { success: false, error: "Removed — refresh to see the task." };
}

/** Clears an upload that was never attached (e.g. a retaken photo). Only your own unattached files can be removed. */
export async function discardUnattachedPhoto(paths: string[]): Promise<SimpleResult> {
  const userId = await currentUserId();
  if (!userId) return { success: true };
  const mine = (paths ?? []).filter((p) => typeof p === "string" && p.startsWith(`${userId}/`) && !p.includes(".."));
  if (!mine.length) return { success: true };
  const supabase = createClient();
  const { data: linked } = await supabase.from("action_photos").select("storage_path, thumb_path").in("storage_path", mine);
  const keep = new Set(((linked ?? []) as any[]).flatMap((r) => [r.storage_path, r.thumb_path]));
  const remove = mine.filter((p) => !keep.has(p));
  if (remove.length) await supabase.storage.from(TASK_PHOTO_BUCKET).remove(remove);
  return { success: true };
}

