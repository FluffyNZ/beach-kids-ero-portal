"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Drawer } from "@/components/ui/drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { completeAction, deleteAction, reopenAction } from "@/lib/actions/actions";
import { addTaskPhotos, moveOutOfInbox, organiseTask, removeTaskPhoto } from "@/lib/actions/quick-tasks";
import { MAX_PHOTOS_PER_TASK, PHOTO_TASK_TITLE, capturedLabel } from "@/lib/tasks/quick";
import { dueLabel, isOverdueTask, taskTitle } from "@/lib/tasks/order";
import { nzDateOf, taskLongDate } from "@/lib/tasks/dates";
import type { TaskOrganiseOptions, TaskPhoto, TaskRow } from "@/lib/tasks/types";
import { cn } from "@/lib/utils";
import { PhotoViewer } from "./task-inbox";
import { CameraIcon } from "./quick-capture";
import { preparePhoto, uploadPhoto, type PreparedPhoto } from "./photo-upload";

export type QuickChange = "saved" | "completed" | "reopened" | "moved" | "deleted" | "photos";

/** A task that isn't an ERO follow-up: organise it whenever you're ready. Everything is optional. */
export function QuickTaskDetail({
  task,
  todayNz,
  options,
  onClose,
  onChanged,
}: {
  task: TaskRow | null;
  todayNz: string;
  options: TaskOrganiseOptions;
  onClose: () => void;
  onChanged: (task: TaskRow, change: QuickChange) => void;
}) {
  return (
    <Drawer open={Boolean(task)} onRequestClose={onClose} title={task ? taskTitle(task.description) : ""} description={task?.inInbox && task.status !== "completed" ? "In the Inbox" : "Task"}>
      {task && <Body key={task.id} task={task} todayNz={todayNz} options={options} onChanged={onChanged} onClose={onClose} />}
    </Drawer>
  );
}

function Body({ task, todayNz, options, onChanged, onClose }: { task: TaskRow; todayNz: string; options: TaskOrganiseOptions; onChanged: (task: TaskRow, change: QuickChange) => void; onClose: () => void }) {
  const router = useRouter();
  const done = task.status === "completed";
  const initial = () => ({
    title: task.description === PHOTO_TASK_TITLE ? "" : task.description,
    notes: task.notes ?? "",
    assignedStaffId: task.assignedStaffId ?? "",
    place: task.roomId ? `room:${task.roomId}` : task.area ? "other" : "",
    area: task.area ?? "",
    dueDate: task.dueDate ?? "",
  });
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [viewing, setViewing] = useState<TaskPhoto | null>(null);
  const [pendingPhoto, setPendingPhoto] = useState<PreparedPhoto | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  // A photo task opens ready to be named.
  useEffect(() => {
    // After the panel has taken focus itself.
    if (task.description === PHOTO_TASK_TITLE && !done) {
      const t = setTimeout(() => titleRef.current?.focus(), 50);
      return () => clearTimeout(t);
    }
  }, [task.description, done]);

  const base = initial();
  const dirty = JSON.stringify(f) !== JSON.stringify(base);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setSaved(null);
  };

  async function run(label: string, fn: () => Promise<{ success: true; task?: TaskRow } | { success: false; error: string } | any>, change: QuickChange, after?: (t: TaskRow | undefined) => void) {
    setBusy(label);
    setError(null);
    setSaved(null);
    try {
      const res = await fn();
      if (!res.success) return setError(res.error);
      router.refresh();
      const updated: TaskRow | undefined = res.task;
      onChanged(updated ?? task, change);
      after?.(updated);
    } catch {
      setError("Something went wrong. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  const saveDetails = () =>
    run(
      "save",
      () =>
        organiseTask(task.id, {
          title: f.title.trim() || (task.photos.length ? PHOTO_TASK_TITLE : ""),
          notes: f.notes,
          assignedStaffId: f.assignedStaffId || null,
          roomId: f.place.startsWith("room:") ? f.place.slice(5) : null,
          area: f.place === "other" ? f.area : "",
          dueDate: f.dueDate || null,
        }),
      "saved",
      () => setSaved("Saved.")
    );

  async function addPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    try {
      const p = await preparePhoto(file);
      setPendingPhoto(p);
      await uploadPending(p);
    } catch (err: any) {
      setError(err?.message || "That photo couldn't be used.");
    }
  }

  async function uploadPending(p: PreparedPhoto) {
    setBusy("photo");
    const up = await uploadPhoto(p, task.id);
    if (!up.ok) {
      setBusy(null);
      setError(up.error);
      return;
    }
    await run("photo", () => addTaskPhotos(task.id, [up.upload]), "photos", () => setPendingPhoto(null));
  }

  const status = done ? { tone: "ready" as const, label: "Completed" } : isOverdueTask(task, todayNz) ? { tone: "action" as const, label: "Overdue" } : task.inInbox ? { tone: "neutral" as const, label: "In the Inbox" } : { tone: "neutral" as const, label: "Open" };
  const idp = `qt-${task.id.slice(0, 6)}`;

  return (
    <div className="flex flex-col gap-5" data-quick-detail={task.id}>
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill tone={status.tone}>{status.label}</StatusPill>
        {!done && task.dueDate && <span className="text-sm text-charcoal/70">{dueLabel(task.dueDate, todayNz)}</span>}
      </div>

      <section className="flex flex-col gap-2" aria-label="Photos">
        <div className="flex flex-wrap gap-2" data-detail-photos>
          {task.photos.map((p) => (
            <div key={p.id} className="relative">
              <button type="button" className="h-24 w-24 overflow-hidden rounded-xl border border-charcoal/10 bg-canvas" onClick={() => setViewing(p)} aria-label="Open photo" data-detail-thumb>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.thumbUrl} alt="" className="h-full w-full object-cover" />
              </button>
              {!done && (
                <button type="button" className="absolute -right-1.5 -top-1.5 flex h-7 w-7 items-center justify-center rounded-full border border-charcoal/15 bg-white text-xs text-charcoal shadow" aria-label="Remove this photo" disabled={busy !== null} onClick={() => run("photo", () => removeTaskPhoto(p.id), "photos")} data-remove-detail-photo>
                  ✕
                </button>
              )}
              {p.capturedAt && <p className="mt-0.5 w-24 truncate text-[11px] text-charcoal/60">{capturedLabel(p.capturedAt)}</p>}
            </div>
          ))}
          {pendingPhoto && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={pendingPhoto.previewUrl} alt="Uploading" className="h-24 w-24 rounded-xl object-cover opacity-60" />
          )}
          {!done && task.photos.length < MAX_PHOTOS_PER_TASK && (
            <button type="button" className="flex h-24 w-24 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-charcoal/25 text-xs font-medium text-charcoal/80 hover:bg-lilac-50" onClick={() => fileRef.current?.click()} disabled={busy !== null} data-add-detail-photo>
              <CameraIcon />
              {busy === "photo" ? "Uploading…" : "Add photo"}
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={addPhoto} aria-label="Add a photo" data-detail-photo-input />
        </div>
        {pendingPhoto && busy !== "photo" && error && (
          <button type="button" className="btn-secondary self-start px-3 py-1.5" onClick={() => uploadPending(pendingPhoto)} data-retry-detail-photo>
            Retry photo
          </button>
        )}
      </section>

      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty && !done) void saveDetails();
        }}
      >
        <div>
          <label className="label" htmlFor={`${idp}-title`}>
            Name
          </label>
          <input ref={titleRef} id={`${idp}-title`} className="input text-base" value={f.title} placeholder={task.photos.length ? "e.g. Fix cupboard hinge in Tainui" : ""} onChange={(e) => set("title", e.target.value)} disabled={done} maxLength={1000} data-detail-title />
        </div>
        <div>
          <label className="label" htmlFor={`${idp}-notes`}>
            Notes (optional)
          </label>
          <textarea id={`${idp}-notes`} className="input min-h-[88px] text-base" value={f.notes} onChange={(e) => set("notes", e.target.value)} disabled={done} maxLength={4000} data-detail-notes />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor={`${idp}-staff`}>
              Assigned to (optional)
            </label>
            <select id={`${idp}-staff`} className="input" value={f.assignedStaffId} onChange={(e) => set("assignedStaffId", e.target.value)} disabled={done} data-detail-staff>
              <option value="">Nobody yet</option>
              {options.staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor={`${idp}-due`}>
              Due date (optional)
            </label>
            <input id={`${idp}-due`} type="date" className="input" value={f.dueDate} onChange={(e) => set("dueDate", e.target.value)} disabled={done} data-detail-due />
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor={`${idp}-place`}>
              Room or area (optional)
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <select id={`${idp}-place`} className="input sm:max-w-[14rem]" value={f.place} onChange={(e) => set("place", e.target.value)} disabled={done} data-detail-place>
                <option value="">Not set</option>
                {options.rooms.map((r) => (
                  <option key={r.id} value={`room:${r.id}`}>
                    {r.name}
                  </option>
                ))}
                <option value="other">Another area…</option>
              </select>
              {f.place === "other" && <input className="input flex-1" aria-label="Area" placeholder="e.g. Playground, kitchen, office" value={f.area} maxLength={80} onChange={(e) => set("area", e.target.value)} disabled={done} data-detail-area />}
            </div>
          </div>
        </div>
        {!done && (
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className="btn-primary" disabled={!dirty || busy !== null} data-save-details>
              {busy === "save" ? "Saving…" : "Save changes"}
            </button>
            {saved && !dirty && <span className="text-sm font-medium text-status-ready">{saved}</span>}
          </div>
        )}
      </form>

      {error && (
        <p role="alert" className="rounded-xl bg-status-actionBg px-3 py-2 text-sm text-charcoal" data-detail-error>
          {error}
        </p>
      )}

      <div className="flex flex-col gap-2 border-t border-charcoal/10 pt-4">
        {done ? (
          <button type="button" className="btn-secondary self-start" disabled={busy !== null} onClick={() => run("reopen", () => reopenAction(task.id), "reopened")} data-reopen>
            {busy === "reopen" ? "Reopening…" : "Reopen task"}
          </button>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={busy !== null || dirty} onClick={() => run("complete", () => completeAction(task.id), "completed")} data-complete>
              {busy === "complete" ? "Saving…" : "Mark complete"}
            </button>
            {task.inInbox && (
              <button type="button" className="btn-secondary" disabled={busy !== null || dirty} onClick={() => run("move", () => moveOutOfInbox(task.id), "moved")} data-move-out>
                {busy === "move" ? "Moving…" : "Move out of Inbox"}
              </button>
            )}
            {confirmDelete ? (
              <>
                <button type="button" className="btn-danger" disabled={busy !== null} onClick={() => run("delete", () => deleteAction(task.id), "deleted", () => onClose())} data-confirm-delete>
                  {busy === "delete" ? "Removing…" : "Remove task"}
                </button>
                <button type="button" className="btn-ghost" onClick={() => setConfirmDelete(false)}>
                  Keep
                </button>
              </>
            ) : (
              <button type="button" className="btn-ghost ml-auto text-status-action" disabled={busy !== null} onClick={() => setConfirmDelete(true)} data-delete>
                Remove
              </button>
            )}
          </div>
        )}
        {dirty && !done && <p className="text-xs text-charcoal/60">Save your changes first.</p>}
        {task.inInbox && !done && <p className="text-xs text-charcoal/60">Moving it out of the Inbox keeps it open in the task list. Completing is separate.</p>}
      </div>

      <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-charcoal/50">Added</dt>
          <dd className="mt-0.5 text-charcoal">
            {taskLongDate(nzDateOf(task.createdAt))}
            {task.createdByName && <span className="text-charcoal/70"> by {task.createdByName}</span>}
          </dd>
        </div>
        {done && (
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-charcoal/50">Completed</dt>
            <dd className="mt-0.5 text-charcoal">
              {task.completionDate ? taskLongDate(task.completionDate) : "Date not recorded"}
              {task.completedByName && <span className="text-charcoal/70"> by {task.completedByName}</span>}
            </dd>
          </div>
        )}
        <div className={cn("sm:col-span-2")} data-who-can-see>
          <dt className="text-xs font-semibold uppercase tracking-wide text-charcoal/50">Who can see this</dt>
          <dd className="mt-0.5 text-charcoal">
            Everyone with an Earlydesk login ({options.viewerCount} {options.viewerCount === 1 ? "person" : "people"}). Its photos follow the same rule — they open only for someone signed in who can see this task, and never appear in Marketing.
          </dd>
        </div>
      </dl>
      <PhotoViewer photo={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}
