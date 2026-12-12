"use client";

import { useEffect, useRef, useState } from "react";
import { createQuickTask, discardUnattachedPhoto } from "@/lib/actions/quick-tasks";
import { organiseTaskText, saveOrganisedTasks, type OrganiseRoom } from "@/lib/actions/task-organise";
import type { SaveItem, TaskSuggestion } from "@/lib/tasks/organise";
import { OrganiseReview } from "./organise-review";
import { QUICK_TITLE_LIMIT } from "@/lib/tasks/quick";
import type { TaskRow } from "@/lib/tasks/types";
import { cn } from "@/lib/utils";
import { newKey, preparePhoto, uploadPhoto, type PreparedPhoto } from "./photo-upload";

type Phase = "idle" | "preparing" | "uploading" | "saving" | "organising" | "error";

export function CameraIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.4-2h6.2l1.4 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5v-9Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <circle cx="12" cy="13" r="3.4" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

/** Phones and tablets get "Take photo" / "Choose from photos"; computers get an upload button. */
function useTouchDevice(): boolean {
  const [touch, setTouch] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia?.("(pointer: coarse)");
    setTouch(Boolean(mq?.matches));
  }, []);
  return touch;
}

/**
 * "What needs doing?" — type and press Enter, or take a photo, and keep
 * walking. Nothing else is asked for. "Organise" is the optional extra: AI
 * suggests tidy tasks from what was typed (several if several jobs were
 * typed) for a person to check and confirm; Save still saves as typed. A task is only reported as saved once
 * it (and its photo) has really saved; if anything fails, the text and photo
 * stay on screen and Retry uses the same key, so it never saves twice.
 */
export function QuickCapture({ onSaved, autoFocus = false, idPrefix = "qc", compact = false }: { onSaved: (task: TaskRow) => void; autoFocus?: boolean; idPrefix?: string; compact?: boolean }) {
  const touch = useTouchDevice();
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const keyRef = useRef(newKey());
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const [review, setReview] = useState<{ suggestions: TaskSuggestion[]; rooms: OrganiseRoom[]; text: string } | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const busy = phase === "preparing" || phase === "uploading" || phase === "saving" || phase === "organising" || reviewBusy;

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 4000);
    return () => clearTimeout(t);
  }, [flash]);

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    setMenu(false);
    if (!file) return;
    setError(null);
    setPhase("preparing");
    try {
      const next = await preparePhoto(file);
      // Replacing a photo that already uploaded (a retake after a failed save): tidy the old file away.
      if (photo?.uploaded) void discardUnattachedPhoto([photo.uploaded.path, photo.uploaded.thumbPath ?? ""].filter(Boolean));
      setPhoto(next);
      setPhase("idle");
    } catch (err: any) {
      setPhase("idle");
      setError(err?.message || "That photo couldn't be used.");
    }
  }

  function removePhoto() {
    if (photo?.uploaded) void discardUnattachedPhoto([photo.uploaded.path, photo.uploaded.thumbPath ?? ""].filter(Boolean));
    setPhoto(null);
    if (phase === "error") setPhase("idle");
    setError(null);
  }

  function openPicker() {
    if (touch) setMenu((m) => !m);
    else libraryRef.current?.click();
  }

  async function save() {
    if (busy) return;
    const title = text.replace(/\s+/g, " ").trim();
    if (!title && !photo) {
      setError("Type what needs doing, or add a photo.");
      inputRef.current?.focus();
      return;
    }
    if (title.length > QUICK_TITLE_LIMIT) return setError(`Keep it under ${QUICK_TITLE_LIMIT} characters.`);
    setError(null);
    const uploads = [];
    if (photo) {
      setPhase("uploading");
      const up = await uploadPhoto(photo, keyRef.current);
      if (!up.ok) {
        setPhase("error");
        setError(up.error);
        return;
      }
      uploads.push(up.upload);
    }
    setPhase("saving");
    let res;
    try {
      res = await createQuickTask(keyRef.current, title, uploads);
    } catch {
      res = { success: false as const, error: "Not saved — check your connection and tap Retry. Your task is still here." };
    }
    if (!res.success) {
      setPhase("error");
      setError(res.error);
      return;
    }
    // Saved for real: now it's safe to clear the box and start the next one.
    onSaved(res.task);
    if (photo) URL.revokeObjectURL(photo.previewUrl);
    setText("");
    setPhoto(null);
    keyRef.current = newKey();
    setPhase("idle");
    setFlash(res.task.photos.length && !title ? "Photo task saved to the Inbox." : "Saved to the Inbox.");
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  async function organise() {
    if (busy) return;
    const note = text.trim();
    if (!note) {
      setError("Type what needs doing first, then Organise.");
      inputRef.current?.focus();
      return;
    }
    setError(null);
    setReview(null);
    setPhase("organising");
    let res;
    try {
      res = await organiseTaskText(note);
    } catch {
      res = { ok: false as const, error: "Organise couldn't be reached. Check your connection, or Save it as typed." };
    }
    setPhase("idle");
    if (!res.ok) return setError(res.error);
    setReviewError(null);
    setReview({ suggestions: res.suggestions, rooms: res.rooms, text: note });
  }

  async function confirmOrganised(items: SaveItem[]) {
    setReviewBusy(true);
    setReviewError(null);
    let res;
    try {
      res = await saveOrganisedTasks({ items });
    } catch {
      res = { ok: false as const, error: "Not saved — check your connection and press Confirm again. Nothing will be saved twice." };
    }
    setReviewBusy(false);
    if (!res.ok) return setReviewError(res.error);
    res.tasks.forEach((t) => onSaved(t));
    setReview(null);
    setText("");
    keyRef.current = newKey();
    setFlash(res.warning ?? (res.tasks.length === 1 ? "Task saved." : `${res.tasks.length} tasks saved.`));
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  const status =
    phase === "organising" ? "Organising…" : phase === "preparing" ? "Getting the photo ready…" : phase === "uploading" ? "Uploading photo…" : phase === "saving" ? "Saving…" : null;

  return (
    <form
      className={cn("flex flex-col gap-2", compact ? "" : "card px-3 py-3 sm:px-4")}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      data-quick-capture={idPrefix}
      aria-busy={busy}
    >
      <label htmlFor={`${idPrefix}-text`} className="sr-only">
        What needs doing?
      </label>
      <div className="flex items-center gap-2">
        <input
          ref={inputRef}
          id={`${idPrefix}-text`}
          className="input h-12 min-w-0 flex-1 text-base"
          placeholder="What needs doing?"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={QUICK_TITLE_LIMIT}
          value={text}
          readOnly={busy}
          onChange={(e) => {
            setText(e.target.value);
            if (error && phase !== "error") setError(null);
          }}
          data-quick-text
        />
        <div className="relative">
          <button
            type="button"
            className={cn("flex h-12 w-12 items-center justify-center rounded-xl border bg-white text-charcoal hover:bg-lilac-50", photo ? "border-lilac-400" : "border-charcoal/15")}
            aria-label={touch ? "Add a photo" : "Upload a photo"}
            aria-expanded={touch ? menu : undefined}
            onClick={openPicker}
            disabled={busy}
            data-camera-button
          >
            <CameraIcon />
          </button>
          {menu && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} aria-hidden="true" />
              <div className="absolute right-0 top-14 z-40 flex w-52 flex-col overflow-hidden rounded-xl border border-charcoal/10 bg-white shadow-cardHover" role="menu">
                <button type="button" role="menuitem" className="min-h-[48px] px-4 text-left text-sm font-medium text-charcoal hover:bg-lilac-50" onClick={() => cameraRef.current?.click()} data-take-photo>
                  Take photo
                </button>
                <button type="button" role="menuitem" className="min-h-[48px] border-t border-charcoal/10 px-4 text-left text-sm font-medium text-charcoal hover:bg-lilac-50" onClick={() => libraryRef.current?.click()} data-choose-photo>
                  Choose from photos
                </button>
              </div>
            </>
          )}
        </div>
        <button type="submit" className="btn-primary hidden h-12 px-4 sm:inline-flex" disabled={busy} data-save-desktop>
          {phase === "uploading" ? "Uploading…" : phase === "saving" ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          className="btn-secondary hidden h-12 px-4 sm:inline-flex"
          disabled={busy || Boolean(photo)}
          title={photo ? "Save photo tasks to the Inbox, then organise them there." : "Suggest tidy tasks from what you've typed"}
          onClick={() => void organise()}
          data-organise
        >
          {phase === "organising" ? "Organising…" : "Organise"}
        </button>
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={pick} aria-label="Take a photo" data-camera-input />
        <input ref={libraryRef} type="file" accept="image/*" className="hidden" onChange={pick} aria-label="Choose a photo" data-library-input />
      </div>

      {photo && (
        <div className="flex items-center gap-3 rounded-xl bg-canvas px-2 py-2" data-photo-preview>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo.previewUrl} alt="Photo to attach" className="h-16 w-16 rounded-lg object-cover" />
          <div className="min-w-0 flex-1 text-sm text-charcoal/80">{photo.uploaded ? "Photo uploaded — save to finish." : "Photo ready."}</div>
          <button type="button" className="btn-ghost px-2 py-1.5 text-sm" onClick={() => (touch ? cameraRef.current?.click() : libraryRef.current?.click())} disabled={busy} data-retake>
            {touch ? "Retake" : "Change"}
          </button>
          <button type="button" className="btn-ghost px-2 py-1.5 text-sm" onClick={removePhoto} disabled={busy} data-remove-photo>
            Remove
          </button>
        </div>
      )}

      <button type="submit" className="btn-primary min-h-[48px] w-full text-base sm:hidden" disabled={busy} data-save-mobile>
        {phase === "uploading" ? "Uploading photo…" : phase === "saving" ? "Saving…" : phase === "error" ? "Retry saving" : "Save task"}
      </button>
      {!photo && (
        <button type="button" className="btn-secondary min-h-[48px] w-full text-base sm:hidden" disabled={busy} onClick={() => void organise()} data-organise-mobile>
          {phase === "organising" ? "Organising…" : "Organise into tasks"}
        </button>
      )}

      <div aria-live="polite" className="min-h-0 text-sm">
        {status && (
          <p className="flex items-center gap-2 text-charcoal/70" data-capture-status={phase}>
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-charcoal/20 border-t-charcoal" aria-hidden="true" />
            {status}
          </p>
        )}
        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-status-actionBg px-3 py-2 text-charcoal" data-capture-error>
            <span className="min-w-0 flex-1">{error}</span>
            {phase === "error" && (
              <button type="submit" className="btn-secondary px-3 py-1.5" data-retry>
                Retry
              </button>
            )}
          </div>
        )}
        {flash && !status && !error && (
          <p className="font-medium text-status-ready" data-capture-saved>
            ✓ {flash}
          </p>
        )}
      </div>

      {review && (
        <OrganiseReview
          key={review.text}
          suggestions={review.suggestions}
          rooms={review.rooms}
          busy={reviewBusy}
          error={reviewError}
          altLabel="Save as I typed it"
          onConfirm={(items) => void confirmOrganised(items)}
          onAlt={() => {
            setReview(null);
            void save();
          }}
          onCancel={() => {
            setReview(null);
            setReviewError(null);
            requestAnimationFrame(() => inputRef.current?.focus());
          }}
        />
      )}
    </form>
  );
}
