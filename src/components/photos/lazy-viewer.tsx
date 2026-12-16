"use client";

// Photos: the existing viewer, opened from places that don't load the
// gallery's rooms, children and albums up front (Home, a child's Overview).
// Those are fetched the first time a photo is opened, then reused.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PhotoViewer } from "@/components/photos/photo-viewer";
import { loadPhotoContext } from "@/lib/actions/photos";
import type { GridPhoto, PhotoContext } from "@/lib/data/photos";

let cached: Promise<{ ok: true; ctx: PhotoContext } | { ok: false; error: string }> | null = null;

export function LazyPhotoViewer({ photos, index, onIndex, onClose }: { photos: GridPhoto[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const router = useRouter();
  const [ctx, setCtx] = useState<PhotoContext | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    cached ??= loadPhotoContext();
    cached.then((r) => {
      if (!live) return;
      if (r.ok) setCtx(r.ctx);
      else {
        cached = null;
        setError(r.error);
      }
    });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !ctx && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ctx, onClose]);
  if (!ctx) {
    return (
      <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#141318] text-sm text-white/80" role="dialog" aria-modal="true" aria-label="Photo" data-viewer-loading>
        {error ? (
          <span className="flex flex-col items-center gap-3">
            {error}
            <button type="button" className="rounded-lg bg-white/10 px-3 py-1.5" onClick={onClose}>
              Close
            </button>
          </span>
        ) : (
          "Opening photo…"
        )}
      </div>
    );
  }
  return (
    <PhotoViewer
      photos={photos}
      index={index}
      ctx={ctx}
      onIndex={onIndex}
      onClose={onClose}
      onRemoved={() => {
        onClose();
        router.refresh();
      }}
      onTagged={() => router.refresh()}
    />
  );
}
