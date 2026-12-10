// Quick Task Inbox (migration 0086): helpers shared by the server and the screens.
import type { TaskRow } from "./types";

export const TASK_PHOTO_BUCKET = "task-photos";
export const PHOTO_TASK_TITLE = "Photo task";
export const QUICK_TITLE_LIMIT = 1000;
export const TASK_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"] as const;
export const TASK_PHOTO_MAX_BYTES = 15 * 1024 * 1024;
export const MAX_PHOTOS_PER_TASK = 10;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: unknown): s is string => typeof s === "string" && UUID.test(s);

/**
 * A photo's address in Earlydesk. It always goes through Earlydesk, which
 * checks the reader is signed in and can see the task — never a public or
 * long-lived storage link.
 */
export function taskPhotoUrl(photoId: string, thumb = false): string {
  return `/api/tasks/photos/${photoId}${thumb ? "?size=thumb" : ""}`;
}

/** Storage path for a captured photo: {user}/{task key}/{photo key}.jpg (+ _t for the thumbnail). */
export function taskPhotoPath(userId: string, taskKey: string, photoKey: string, ext: string, thumb = false): string {
  return `${userId}/${taskKey}/${photoKey}${thumb ? "_t" : ""}.${ext}`;
}

export function extForType(mime: string): string {
  return mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : mime === "image/heic" ? "heic" : mime === "image/heif" ? "heif" : "jpg";
}

/** Open tasks still waiting in the Inbox, newest first. */
export function inboxTasks(tasks: TaskRow[]): TaskRow[] {
  return tasks.filter((t) => t.inInbox && t.status !== "completed").sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}

/** Open tasks for the main list (anything not waiting in the Inbox). */
export function organisedTasks(tasks: TaskRow[]): TaskRow[] {
  return tasks.filter((t) => !t.inInbox);
}

/** "Just now", "5 min ago", "2:15 pm", "Yesterday 4:10 pm", "Tue 8 Dec". NZ time. */
export function addedLabel(iso: string, now: Date = new Date()): string {
  const t = new Date(iso);
  const mins = Math.round((now.getTime() - t.getTime()) / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland" }).format(d);
  const time = new Intl.DateTimeFormat("en-NZ", { hour: "numeric", minute: "2-digit", timeZone: "Pacific/Auckland" }).format(t).replace(/\s/g, " ");
  if (day(t) === day(now)) return time;
  const yesterday = new Date(now.getTime() - 86400000);
  if (day(t) === day(yesterday)) return `Yesterday ${time}`;
  return new Intl.DateTimeFormat("en-NZ", { weekday: "short", day: "numeric", month: "short", timeZone: "Pacific/Auckland" }).format(t).replace(",", "");
}

/** "Wed 10 Dec, 2:15 pm" */
export function capturedLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-NZ", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Pacific/Auckland" }).format(new Date(iso));
}

/** Where a task is: a room name or a typed-in area. */
export function placeLabel(task: Pick<TaskRow, "roomName" | "area">): string | null {
  return task.roomName ?? (task.area?.trim() || null);
}

/** Plain-language messages for database errors raised by 0086. */
export function quickTaskError(message: string | undefined, fallback: string): string {
  const m = message ?? "";
  if (/create_quick_task|action_photos|in_inbox|client_key/.test(m) && /does not exist|schema cache|could not find/i.test(m)) return "Quick tasks need database update 0086 to be run in Supabase first.";
  if (/quick_task_empty/.test(m)) return "Type what needs doing, or add a photo.";
  if (/quick_task_title_too_long/.test(m)) return `Keep it under ${QUICK_TITLE_LIMIT} characters.`;
  if (/quick_task_photo_path_invalid/.test(m)) return "That photo couldn't be attached. Remove it and add it again.";
  if (/quick_task_not_signed_in/.test(m)) return "You've been signed out. Sign in again — your task is still here.";
  if (/action_photos_mime_valid/.test(m)) return "Photos must be JPG, PNG, WebP or HEIC.";
  return fallback;
}
