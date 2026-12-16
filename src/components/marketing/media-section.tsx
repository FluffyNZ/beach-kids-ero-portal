"use client";

import { useRef, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { PhotoPickerDialog } from "@/components/photos/photo-picker";
import { IG_MAX_RATIO, IG_MIN_RATIO, mediaIssues, shapeLabel } from "@/lib/marketing/media-validation";
import { fileSizeLabel } from "@/lib/marketing/format";
import { cn } from "@/lib/utils";
import type { MarketingPlatform, MarketingPostMedia } from "@/lib/types";

const ACCEPT = "image/jpeg,image/png,image/webp,video/mp4,video/quicktime";

/** Reads the pixel size (and video length) in the browser before upload. */
async function measureFile(file: File): Promise<{ width: number | null; height: number | null; duration: number | null }> {
  const url = URL.createObjectURL(file);
  try {
    if (file.type.startsWith("video/")) {
      return await new Promise((resolve) => {
        const v = document.createElement("video");
        v.preload = "metadata";
        v.onloadedmetadata = () => resolve({ width: v.videoWidth || null, height: v.videoHeight || null, duration: Number.isFinite(v.duration) ? v.duration : null });
        v.onerror = () => resolve({ width: null, height: null, duration: null });
        v.src = url;
      });
    }
    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth || null, height: img.naturalHeight || null, duration: null });
      img.onerror = () => resolve({ width: null, height: null, duration: null });
      img.src = url;
    });
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

type PrepareMode = "pad" | "crop";

/** Makes an Instagram-ready JPEG in the browser. "pad" keeps the whole
 * design and adds margins; "crop" trims to fit (only when chosen). */
async function prepareForInstagram(src: string, mode: PrepareMode, background: "white" | "edges"): Promise<Blob> {
  const res = await fetch(src, { mode: "cors" });
  if (!res.ok) throw new Error("download");
  const bitmap = await createImageBitmap(await res.blob());
  const r = bitmap.width / bitmap.height;
  const target = r < IG_MIN_RATIO ? IG_MIN_RATIO : r > IG_MAX_RATIO ? IG_MAX_RATIO : r;
  const W = 1080;
  const H = Math.round(W / target);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");

  let fill = "#ffffff";
  if (background === "edges") {
    const probe = document.createElement("canvas");
    probe.width = 32;
    probe.height = 32;
    const p = probe.getContext("2d")!;
    p.drawImage(bitmap, 0, 0, 32, 32);
    const px = p.getImageData(0, 0, 32, 32).data;
    // Margins go on the sides of a tall image (top and bottom of a wide
    // one), so sample those edges and use their most common colour.
    const buckets = new Map<string, { n: number; r: number; g: number; b: number }>();
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const edge = r < 1 ? x === 0 || x === 31 : y === 0 || y === 31;
        if (!edge) continue;
        const i = (y * 32 + x) * 4;
        const key = `${px[i] >> 4}-${px[i + 1] >> 4}-${px[i + 2] >> 4}`;
        const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
        bucket.n += 1;
        bucket.r += px[i];
        bucket.g += px[i + 1];
        bucket.b += px[i + 2];
        buckets.set(key, bucket);
      }
    }
    const top = Array.from(buckets.values()).sort((a, b) => b.n - a.n)[0];
    if (top) fill = `rgb(${Math.round(top.r / top.n)}, ${Math.round(top.g / top.n)}, ${Math.round(top.b / top.n)})`;
  }
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, W, H);
  const scale = mode === "pad" ? Math.min(W / bitmap.width, H / bitmap.height) : Math.max(W / bitmap.width, H / bitmap.height);
  const dw = bitmap.width * scale;
  const dh = bitmap.height * scale;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, (W - dw) / 2, (H - dh) / 2, dw, dh);
  return await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), "image/jpeg", 0.9));
}

/** A JPEG copy of a Photos photo (Instagram needs JPEG). */
async function galleryJpeg(url: string): Promise<File> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("That photo couldn't be opened. Try again.");
  const bitmap = await createImageBitmap(await res.blob());
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't prepare photos.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.9));
  if (!blob) throw new Error("The photo couldn't be prepared.");
  return new File([blob], `from-photos-${Date.now()}.jpg`, { type: "image/jpeg" });
}

export function MediaSection({
  media,
  platforms,
  editable,
  busy,
  onUpload,
  onRemove,
  onInstagramOff,
  photosAvailable = false,
}: {
  media: MarketingPostMedia | null;
  platforms: MarketingPlatform[];
  editable: boolean;
  busy: boolean;
  onUpload: (file: File, facts: { width: number | null; height: number | null; duration: number | null }, photoId?: string | null) => Promise<boolean>;
  onRemove: () => Promise<void>;
  onInstagramOff: () => void;
  /** Photos (stage 4): this login can choose from the Photos gallery. */
  photosAvailable?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [prepareOpen, setPrepareOpen] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [picking, setPicking] = useState(false);
  const fromPhotos = photosAvailable && editable && (
    <button type="button" className="btn-secondary px-3 py-1.5" disabled={busy} onClick={() => setPicking(true)} data-marketing-from-photos>
      Choose from Photos
    </button>
  );

  const issues = media ? mediaIssues(media, platforms) : [];
  const fixable = issues.some((i) => i.fixableInBrowser);

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    await onUpload(file, await measureFile(file));
  }

  return (
    <div className="flex flex-col gap-4 px-5 pb-5">
      <input ref={inputRef} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} onChange={pick} aria-label="Choose a photo or video" />
      {!media ? (
        <button
          type="button"
          disabled={!editable || busy}
          onClick={() => inputRef.current?.click()}
          className="flex flex-col items-center gap-1.5 rounded-xl border border-dashed border-charcoal/25 bg-canvas px-4 py-8 text-center transition-colors hover:border-lilac-600 hover:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span className="text-sm font-medium text-charcoal">{busy ? "Uploading…" : "Add a photo or video"}</span>
          <span className="text-sm text-charcoal/70">JPEG or PNG photos, MP4 or MOV video. One per post.</span>
        </button>
      ) : null}
      {!media && fromPhotos && <div className="flex justify-center">{fromPhotos}</div>}
      {!media ? null : (
        <>
          <div className="flex justify-center overflow-hidden rounded-xl border border-charcoal/10 bg-lilac-50">
            {media.mediaType === "image" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={media.url} alt="The uploaded photo, shown in full" className="max-h-80 w-auto max-w-full object-contain" />
            ) : (
              <video src={media.url} controls className="max-h-80 w-full object-contain" />
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-charcoal/80">
              {[
                media.mimeType.replace("image/", "").replace("video/", "").replace("quicktime", "mov").toUpperCase(),
                media.width && media.height ? `${media.width} × ${media.height}` : null,
                shapeLabel(media.width, media.height),
                fileSizeLabel(media.fileSize),
                media.durationSeconds ? `${Math.round(media.durationSeconds)} sec` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {editable && (
              <div className="flex gap-2">
                <button type="button" className="btn-secondary px-3 py-1.5" disabled={busy} onClick={() => inputRef.current?.click()}>
                  {busy ? "Uploading…" : "Replace"}
                </button>
                {fromPhotos}
                <button type="button" className="btn-ghost px-3 py-1.5" disabled={busy} onClick={() => setConfirmRemove(true)}>
                  Remove
                </button>
              </div>
            )}
          </div>

          {issues.length > 0 && (
            <ul className="flex flex-col gap-2" aria-label="Format checks">
              {issues.map((i) => (
                <li
                  key={`${i.platform}-${i.code}`}
                  className={cn("rounded-xl px-3.5 py-2.5 text-sm text-charcoal", i.level === "error" ? "bg-status-actionBg" : "bg-charcoal/[0.04]")}
                >
                  <span className="font-medium">
                    {i.platform === "both" ? "" : i.platform === "facebook" ? "Facebook: " : "Instagram: "}
                  </span>
                  {i.message}
                </li>
              ))}
            </ul>
          )}

          {editable && fixable && media.mediaType === "image" && (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-secondary" onClick={() => setPrepareOpen(true)}>
                Prepare for Instagram
              </button>
              {platforms.includes("facebook") && (
                <button type="button" className="btn-ghost" onClick={onInstagramOff}>
                  Post to Facebook only
                </button>
              )}
            </div>
          )}
        </>
      )}

      {media && prepareOpen && (
        <PrepareDialog
          media={media}
          onClose={() => setPrepareOpen(false)}
          onUse={async (blob) => {
            const name = `instagram-ready-${Date.now()}.jpg`;
            const file = new File([blob], name, { type: "image/jpeg" });
            const facts = await measureFile(file);
            // A copy of a Photos photo stays linked to it (and its tags).
            const ok = await onUpload(file, facts, media.photoId ?? null);
            if (ok) setPrepareOpen(false);
            return ok;
          }}
        />
      )}

      {picking && (
        <PhotoPickerDialog
          uses={platforms.length ? platforms : ["facebook"]}
          title="Choose from Photos"
          onClose={() => setPicking(false)}
          onChosen={async (chosen) => {
            const file = await galleryJpeg(chosen.url);
            const ok = await onUpload(file, await measureFile(file), chosen.photoId);
            if (!ok) throw new Error("The photo couldn't be added. Check the message under the photo and try again.");
            setPicking(false);
          }}
        />
      )}

      <Modal open={confirmRemove} onClose={() => setConfirmRemove(false)} title="Remove this photo or video?">
        <p className="text-sm text-charcoal/80">It will be deleted from this draft. You can upload another one afterwards.</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={() => setConfirmRemove(false)}>
            Keep it
          </button>
          <button
            type="button"
            className="btn-danger"
            disabled={busy}
            onClick={async () => {
              await onRemove();
              setConfirmRemove(false);
            }}
          >
            Remove
          </button>
        </div>
      </Modal>
    </div>
  );
}

function PrepareDialog({ media, onClose, onUse }: { media: MarketingPostMedia; onClose: () => void; onUse: (blob: Blob) => Promise<boolean> }) {
  const [mode, setMode] = useState<PrepareMode>("pad");
  const [background, setBackground] = useState<"white" | "edges">("edges");
  const [preview, setPreview] = useState<{ url: string; blob: Blob } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  async function build(m: PrepareMode, bg: "white" | "edges") {
    setWorking(true);
    setError(null);
    try {
      const blob = await prepareForInstagram(media.url, m, bg);
      setPreview((old) => {
        if (old) URL.revokeObjectURL(old.url);
        return { url: URL.createObjectURL(blob), blob };
      });
    } catch {
      setPreview(null);
      setError("This image couldn't be prepared in the browser. Export a 4:5 JPEG (for example 1080 × 1350) from your design app and use Replace.");
    } finally {
      setWorking(false);
    }
  }

  const tall = media.width && media.height ? media.width / media.height < 1 : true;

  return (
    <Modal open onClose={onClose} title="Prepare for Instagram" size="lg">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-charcoal/80">
          This makes a JPEG copy in a shape Instagram accepts. The new copy replaces the current file, so Facebook will use it too.
        </p>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium text-charcoal">How should it fit?</legend>
          {(
            [
              ["pad", "Add margins (recommended)", "Keeps the whole design. Adds plain space to the sides of the image."],
              ["crop", tall ? "Crop the top and bottom" : "Crop the sides", "Fills the frame, but trims part of the design. Check nothing important is lost."],
            ] as const
          ).map(([value, title, body]) => (
            <label key={value} className={cn("flex cursor-pointer gap-3 rounded-xl border px-3.5 py-3", mode === value ? "border-lilac-600 bg-lilac-50" : "border-charcoal/15")}>
              <input type="radio" name="fit" value={value} checked={mode === value} onChange={() => setMode(value)} className="mt-1 accent-charcoal" />
              <span>
                <span className="block text-sm font-medium text-charcoal">{title}</span>
                <span className="block text-sm text-charcoal/70">{body}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {mode === "pad" && (
          <div>
            <label htmlFor="pad-bg" className="mb-1.5 block text-sm font-medium text-charcoal">
              Margin colour
            </label>
            <select id="pad-bg" className="input max-w-xs" value={background} onChange={(e) => setBackground(e.target.value as "white" | "edges")}>
              <option value="edges">Match the image&apos;s edges</option>
              <option value="white">White</option>
            </select>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-secondary" disabled={working} onClick={() => build(mode, background)}>
            {working ? "Preparing…" : preview ? "Update preview" : "Show preview"}
          </button>
        </div>
        {error && (
          <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
            {error}
          </p>
        )}
        {preview && (
          <div className="flex justify-center rounded-xl border border-charcoal/10 bg-charcoal/[0.04] p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview.url} alt="Preview of the Instagram-ready version" className="max-h-96 w-auto max-w-full border border-charcoal/10" />
          </div>
        )}
        <div className="flex justify-end gap-2 border-t border-charcoal/10 pt-4">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={!preview || working}
            onClick={async () => {
              if (!preview) return;
              setWorking(true);
              const ok = await onUse(preview.blob);
              setWorking(false);
              if (!ok) setError("The new version couldn't be uploaded. Try again.");
            }}
          >
            Use this version
          </button>
        </div>
      </div>
    </Modal>
  );
}
