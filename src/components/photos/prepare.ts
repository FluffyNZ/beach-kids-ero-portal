"use client";

// Photos (0123): gets a picked photo ready to store, in this browser, before
// anything is uploaded:
//   - a fingerprint (SHA-256) of the file as picked, to catch duplicates;
//   - the date it was taken, from the camera data when there is some;
//   - three versions, each drawn fresh, so orientation is corrected and no
//     camera data (GPS location included) goes with them: the full-size
//     original (up to 4096px, JPEG), a display copy (1600px) and a
//     thumbnail (480px), WebP where this browser can make it.
// One photo at a time, so a phone doesn't run out of memory.
import { createClient as createBrowserClient } from "@/lib/supabase/client";
import { jpegTakenAt, nzLocalToIso } from "@/lib/photos/exif";
import { PHOTO_BUCKET, PHOTO_MAX_SOURCE_BYTES, PHOTO_SIZES, nzDate, photoPaths } from "@/lib/photos/rules";

export type PreparedPhoto = {
  id: string;
  name: string;
  sourceType: string;
  hash: string;
  takenAt: string;
  takenAtSource: "camera" | "file" | "upload";
  width: number;
  height: number;
  original: Blob;
  display: Blob;
  thumb: Blob;
  ext: "webp" | "jpg";
  previewUrl: string;
};

export function newId(): string {
  const c = (globalThis as any).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (ch) => (Number(ch) ^ ((Math.random() * 16) >> (Number(ch) / 4))).toString(16));
}

export async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

const isHeic = (f: File) => /heic|heif/i.test(f.type) || /\.(heic|heif)$/i.test(f.name);

type Drawable = { source: CanvasImageSource; width: number; height: number; close: () => void };

/** Decodes with the photo's orientation applied (browsers do this by default). */
async function decode(file: File): Promise<Drawable> {
  try {
    const bm = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
    return { source: bm, width: bm.width, height: bm.height, close: () => bm.close?.() };
  } catch {
    // Safari reads HEIC through an <img>, not createImageBitmap.
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error("decode"));
        i.src = url;
      });
      return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
    } catch {
      URL.revokeObjectURL(url);
      throw new Error(
        isHeic(file)
          ? "This browser can't read HEIC photos. Upload it from an iPhone or Safari, or export it as a JPEG."
          : "That file couldn't be read as a photo. Try a JPEG, PNG or WebP."
      );
    }
  }
}

function draw(img: Drawable, max: number): HTMLCanvasElement {
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.width * scale));
  c.height = Math.max(1, Math.round(img.height * scale));
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("This browser couldn't resize the photo.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img.source, 0, 0, c.width, c.height);
  return c;
}

const toBlob = (c: HTMLCanvasElement, type: string, q: number) =>
  new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("This browser couldn't save the resized photo."))), type, q));

let webpOk: boolean | null = null;
async function canWebp(): Promise<boolean> {
  if (webpOk !== null) return webpOk;
  const c = document.createElement("canvas");
  c.width = c.height = 2;
  const b = await toBlob(c, "image/webp", 0.8).catch(() => null);
  webpOk = b?.type === "image/webp";
  return webpOk;
}

export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const type = (file.type || "").toLowerCase();
  if (type && !type.startsWith("image/") && !isHeic(file)) throw new Error("That isn't a photo. Choose JPEG, PNG, WebP or HEIC files.");
  if (file.size > PHOTO_MAX_SOURCE_BYTES) throw new Error("That file is over 60 MB. Choose a smaller photo.");
  const buf = await file.arrayBuffer();
  const hash = await sha256Hex(buf);
  const local = /jpe?g/.test(type) || /\.jpe?g$/i.test(file.name) ? jpegTakenAt(buf) : null;
  const now = Date.now();
  const takenAt = local ? nzLocalToIso(local) : file.lastModified && file.lastModified > Date.parse("2005-01-01") && file.lastModified <= now ? new Date(file.lastModified).toISOString() : new Date(now).toISOString();
  const takenAtSource: PreparedPhoto["takenAtSource"] = local ? "camera" : file.lastModified ? "file" : "upload";
  const img = await decode(file);
  try {
    const ext = (await canWebp()) ? "webp" : "jpg";
    const small = ext === "webp" ? "image/webp" : "image/jpeg";
    const full = draw(img, PHOTO_SIZES.original);
    const original = await toBlob(full, "image/jpeg", 0.9);
    const display = await toBlob(draw(img, PHOTO_SIZES.display), small, 0.82);
    const thumb = await toBlob(draw(img, PHOTO_SIZES.thumb), small, 0.75);
    const width = full.width, height = full.height;
    full.width = full.height = 0;
    return { id: newId(), name: file.name, sourceType: type || (isHeic(file) ? "image/heic" : ""), hash, takenAt, takenAtSource, width, height, original, display, thumb, ext, previewUrl: URL.createObjectURL(thumb) };
  } finally {
    img.close();
  }
}

const alreadyThere = (m: string | undefined) => /already exists|duplicate|409/i.test(m ?? "");

/** Stores the three versions. Safe to retry: a file that already arrived counts. */
export async function uploadPrepared(p: PreparedPhoto, takenOn = nzDate(p.takenAt)): Promise<{ ok: true; paths: ReturnType<typeof photoPaths> } | { ok: false; error: string }> {
  const paths = photoPaths(p.id, takenOn, p.ext);
  const storage = createBrowserClient().storage.from(PHOTO_BUCKET);
  const ctype = p.ext === "webp" ? "image/webp" : "image/jpeg";
  const parts: Array<[string, Blob, string]> = [
    [paths.thumb, p.thumb, ctype],
    [paths.display, p.display, ctype],
    [paths.original, p.original, "image/jpeg"],
  ];
  try {
    for (const [path, blob, contentType] of parts) {
      const r = await storage.upload(path, blob, { contentType, upsert: false, cacheControl: "3600" });
      if (r.error && !alreadyThere(r.error.message)) return { ok: false, error: "The upload didn't finish. Check the connection and press Retry." };
    }
  } catch {
    return { ok: false, error: "The upload didn't finish. Check the connection and press Retry." };
  }
  return { ok: true, paths };
}
