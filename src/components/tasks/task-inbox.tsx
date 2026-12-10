"use client";

import { useEffect, useState } from "react";
import { PHOTO_TASK_TITLE, addedLabel, capturedLabel } from "@/lib/tasks/quick";
import { taskTitle } from "@/lib/tasks/order";
import type { TaskPhoto, TaskRow } from "@/lib/tasks/types";
import { cn } from "@/lib/utils";

/** Full-size photo over the page. The image itself comes through Earlydesk's access check. */
export function PhotoViewer({ photo, onClose }: { photo: TaskPhoto | null; onClose: () => void }) {
  useEffect(() => {
    if (!photo) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [photo, onClose]);
  if (!photo) return null;
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-charcoal/90" role="dialog" aria-modal="true" aria-label="Photo" data-photo-viewer>
      <div className="flex items-center justify-between px-4 py-3 text-sm text-white">
        <span>{photo.capturedAt ? `Captured ${capturedLabel(photo.capturedAt)}` : ""}</span>
        <div className="flex items-center gap-4">
          <a href={photo.url} target="_blank" rel="noopener" className="underline-offset-4 hover:underline">
            Open full size
          </a>
          <button type="button" className="rounded-full bg-white/10 px-3 py-1.5 font-medium hover:bg-white/20" onClick={onClose} data-close-viewer>
            Close
          </button>
        </div>
      </div>
      <button type="button" className="flex min-h-0 flex-1 items-center justify-center p-3" onClick={onClose} aria-label="Close photo">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo.url} alt="Task photo" className="max-h-full max-w-full rounded-lg object-contain" data-full-photo />
      </button>
    </div>
  );
}

/**
 * The Inbox: newly captured tasks, newest first. Each row is just a tick
 * box, the title, a photo if there is one, and when it was added. Ticking
 * completes it straight away (with Undo); tapping the title opens it.
 */
export function TaskInbox({
  tasks,
  onOpen,
  onToggleComplete,
  pendingIds,
}: {
  tasks: TaskRow[];
  onOpen: (id: string) => void;
  onToggleComplete: (task: TaskRow) => void;
  pendingIds: Set<string>;
}) {
  const [viewing, setViewing] = useState<TaskPhoto | null>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(t);
  }, []);

  return (
    <section aria-labelledby="inbox-heading" className="card overflow-hidden" data-inbox>
      <h2 id="inbox-heading" className="flex items-baseline justify-between gap-2 border-b border-charcoal/10 bg-lilac-50/60 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-charcoal/70 sm:px-5">
        <span>
          Inbox <span className="font-normal">· {tasks.length}</span>
        </span>
        <span className="font-normal normal-case tracking-normal text-charcoal/60">Organise when you&apos;re ready</span>
      </h2>
      {tasks.length === 0 ? (
        <p className="px-4 py-4 text-sm text-charcoal/70 sm:px-5" data-inbox-empty>
          Nothing waiting. Anything you add above lands here first.
        </p>
      ) : (
        <ul className="divide-y divide-charcoal/10">
          {tasks.map((t) => {
            const photo = t.photos[0];
            const isPhotoTask = Boolean(photo) && t.description === PHOTO_TASK_TITLE;
            const done = t.status === "completed";
            const busy = pendingIds.has(t.id);
            return (
              <li key={t.id} className="flex items-center gap-3 px-3 py-2 sm:px-4" data-inbox-row={taskTitle(t.description)} data-task-id={t.id}>
                <label className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
                  <input
                    type="checkbox"
                    className="h-5 w-5 cursor-pointer accent-charcoal"
                    checked={done}
                    disabled={busy}
                    onChange={() => onToggleComplete(t)}
                    aria-label={`Mark “${taskTitle(t.description)}” complete`}
                    data-inbox-check
                  />
                </label>
                <button type="button" className="min-w-0 flex-1 py-1.5 text-left" onClick={() => onOpen(t.id)} data-open-task>
                  <span className={cn("block truncate text-base font-medium sm:text-sm", done ? "text-charcoal/50 line-through" : "text-charcoal", isPhotoTask && "italic")}>{taskTitle(t.description)}</span>
                  <span className="block text-xs text-charcoal/60" data-added>
                    {isPhotoTask && photo.capturedAt ? `Captured ${capturedLabel(photo.capturedAt)}` : `Added ${addedLabel(t.createdAt, now)}`}
                    {t.photos.length > 1 ? ` · ${t.photos.length} photos` : ""}
                  </span>
                </button>
                {photo && (
                  <button type="button" className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-charcoal/10 bg-canvas" onClick={() => setViewing(photo)} aria-label={`Open the photo for “${taskTitle(t.description)}”`} data-thumb>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo.thumbUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <PhotoViewer photo={viewing} onClose={() => setViewing(null)} />
    </section>
  );
}
