"use client";

import { createClient as createBrowserClient } from "@/lib/supabase/client";
import { TASK_PHOTO_BUCKET, TASK_PHOTO_MAX_BYTES, TASK_PHOTO_TYPES, extForType, taskPhotoPath } from "@/lib/tasks/quick";
import type { PhotoUpload } from "@/lib/actions/quick-tasks";

/** A photo picked or taken on this device, ready to upload. */
export type PreparedPhoto = {
  key: string;
  blob: Blob;
  thumb: Blob | null;
  mimeType: string;
  width: number | null;
  height: number | null;
  capturedAt: string | null;
  previewUrl: string;
  /** Set once the upload has succeeded, so a retry doesn't upload it again. */
  uploaded: PhotoUpload | null;
};

export function newKey(): string {
  const c = (globalThis as any).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (ch) => (Number(ch) ^ ((Math.random() * 16) >> (Number(ch) / 4))).toString(16));
}

async function drawScaled(bitmap: ImageBitmap, max: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("blob"))), "image/jpeg", quality));
}

/**
 * Makes a phone photo quick to upload: up to 2000px as a JPEG, plus a small
 * thumbnail for the Inbox. If the browser can't read the image (e.g. some
 * HEIC files on a computer), the original is used as-is.
 */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const type = (file.type || "").toLowerCase();
  if (type && !type.startsWith("image/")) throw new Error("That isn't a photo. Choose a JPG, PNG or HEIC picture.");
  const capturedAt = file.lastModified && file.lastModified > Date.parse("2000-01-01") ? new Date(Math.min(file.lastModified, Date.now())).toISOString() : new Date().toISOString();
  try {
    const bitmap = await createImageBitmap(file);
    const blob = await drawScaled(bitmap, 2000, 0.85);
    const thumb = await drawScaled(bitmap, 360, 0.8);
    const width = Math.round(bitmap.width * Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height)));
    const height = Math.round(bitmap.height * Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height)));
    bitmap.close?.();
    return { key: newKey(), blob, thumb, mimeType: "image/jpeg", width, height, capturedAt, previewUrl: URL.createObjectURL(blob), uploaded: null };
  } catch {
    const mime = type === "image/jpg" ? "image/jpeg" : type;
    if (!(TASK_PHOTO_TYPES as readonly string[]).includes(mime)) throw new Error("That photo couldn't be read. Try a JPG or PNG (on iPhone: Settings → Camera → Formats → Most Compatible).");
    if (file.size > TASK_PHOTO_MAX_BYTES) throw new Error("That photo is over 15 MB. Choose a smaller one.");
    return { key: newKey(), blob: file, thumb: null, mimeType: mime, width: null, height: null, capturedAt, previewUrl: URL.createObjectURL(file), uploaded: null };
  }
}

async function userId(): Promise<string | null> {
  const { data } = await createBrowserClient().auth.getUser();
  return data?.user?.id ?? null;
}

const alreadyThere = (m: string | undefined) => /already exists|duplicate|409/i.test(m ?? "");

/**
 * Uploads a prepared photo into {user}/{folder}/. Safe to call again after a
 * failure: the same file names are used, and a file that already arrived
 * counts as uploaded rather than being stored twice.
 */
export async function uploadPhoto(photo: PreparedPhoto, folder: string): Promise<{ ok: true; upload: PhotoUpload } | { ok: false; error: string }> {
  if (photo.uploaded) return { ok: true, upload: photo.uploaded };
  const uid = await userId();
  if (!uid) return { ok: false, error: "You've been signed out. Sign in again — your task is still here." };
  const storage = createBrowserClient().storage.from(TASK_PHOTO_BUCKET);
  const path = taskPhotoPath(uid, folder, photo.key, extForType(photo.mimeType));
  const thumbPath = photo.thumb ? taskPhotoPath(uid, folder, photo.key, "jpg", true) : null;
  try {
    const main = await storage.upload(path, photo.blob, { contentType: photo.mimeType, upsert: false, cacheControl: "3600" });
    if (main.error && !alreadyThere(main.error.message)) return { ok: false, error: "The photo didn't upload. Check your connection and tap Retry — your text and photo are still here." };
    if (thumbPath && photo.thumb) {
      const t = await storage.upload(thumbPath, photo.thumb, { contentType: "image/jpeg", upsert: false, cacheControl: "3600" });
      if (t.error && !alreadyThere(t.error.message)) return { ok: false, error: "The photo didn't upload. Check your connection and tap Retry — your text and photo are still here." };
    }
  } catch {
    return { ok: false, error: "The photo didn't upload. Check your connection and tap Retry — your text and photo are still here." };
  }
  const upload: PhotoUpload = { path, thumbPath, mimeType: photo.mimeType, fileSize: photo.blob.size, width: photo.width, height: photo.height, capturedAt: photo.capturedAt };
  photo.uploaded = upload;
  return { ok: true, upload };
}
