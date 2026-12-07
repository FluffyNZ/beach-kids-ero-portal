"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Drawer } from "@/components/ui/drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { FormError } from "@/components/ui/save-status";
import { ACTION_PRIORITY_LABEL } from "@/lib/constants";
import { completeAction, deleteAction, reopenAction } from "@/lib/actions/actions";
import { dueLabel, isOverdueTask, taskDetails, taskTitle } from "@/lib/tasks/order";
import { nzDateOf, taskLongDate } from "@/lib/tasks/dates";
import type { TaskRow } from "@/lib/tasks/types";

export type TaskChange = "completed" | "reopened" | "deleted";

/**
 * The task panel: what needs doing, where it came from, and the actions
 * for it. Used on the Tasks page and on the criterion page, so a task looks
 * and behaves the same in both places.
 */
export function TaskDetail({
  task,
  todayNz,
  onClose,
  onEdit,
  onChanged,
  context,
}: {
  task: TaskRow | null;
  todayNz: string;
  onClose: () => void;
  onEdit: (task: TaskRow) => void;
  onChanged: (task: TaskRow, change: TaskChange) => void;
  /** "tasks" shows a link to the criterion; "criterion" shows a link to Tasks. */
  context: "tasks" | "criterion";
}) {
  return (
    <Drawer
      open={Boolean(task)}
      onRequestClose={onClose}
      title={task ? taskTitle(task.description) : ""}
      description={task?.criterion ? `ERO follow-up · ${task.criterion.code}` : "ERO follow-up"}
      footer={task ? <TaskActions key={`${task.id}:${task.status}`} task={task} onEdit={onEdit} onChanged={onChanged} /> : undefined}
    >
      {task && <TaskBody task={task} todayNz={todayNz} context={context} />}
    </Drawer>
  );
}

function statusOf(task: TaskRow, todayNz: string): { tone: "ready" | "attention" | "action" | "neutral"; label: string } {
  if (task.status === "completed") return { tone: "ready", label: "Completed" };
  if (isOverdueTask(task, todayNz)) return { tone: "action", label: "Overdue" };
  if (task.status === "in_progress") return { tone: "attention", label: "In progress" };
  return { tone: "neutral", label: "Open" };
}

function TaskBody({ task, todayNz, context }: { task: TaskRow; todayNz: string; context: "tasks" | "criterion" }) {
  const status = statusOf(task, todayNz);
  const details = taskDetails(task.description);
  const done = task.status === "completed";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill tone={status.tone}>{status.label}</StatusPill>
        {!done && task.dueDate && <span className="text-sm text-charcoal/70">{dueLabel(task.dueDate, todayNz)}</span>}
      </div>

      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-charcoal/50">What needs doing</h3>
        <p className="mt-1.5 whitespace-pre-line break-words text-sm leading-relaxed text-charcoal">
          {details ? `${taskTitle(task.description)}\n${details}` : task.description}
        </p>
      </section>

      {task.criterion && (
        <section className="rounded-xl border border-lilac-200 bg-lilac-50 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-lilac-700">Linked criterion</h3>
          <p className="mt-1.5 text-sm font-medium text-charcoal">
            {task.criterion.code} — {task.criterion.title}
          </p>
          {task.criterion.sectionName && <p className="text-sm text-charcoal/70">{task.criterion.sectionName}</p>}
          {context === "tasks" ? (
            <Link href={`/checklist/${task.criterion.code}`} className="btn-secondary mt-3 w-full sm:w-auto">
              Go to criterion {task.criterion.code}
            </Link>
          ) : (
            <Link
              href={`/actions?${done ? "view=completed&" : ""}open=${task.id}`}
              className="btn-secondary mt-3 w-full sm:w-auto"
            >
              View in Tasks
            </Link>
          )}
          <p className="mt-3 text-sm text-charcoal/70">
            Completing this task doesn’t change the criterion’s compliance status. Update that on the criterion page
            once the requirement is met.
          </p>
        </section>
      )}

      <dl className="grid grid-cols-1 gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
        <Item label="Responsible">{task.owner ?? <span className="text-charcoal/50">No owner recorded</span>}</Item>
        <Item label="Due">
          {task.dueDate ? taskLongDate(task.dueDate) : <span className="text-charcoal/50">No due date</span>}
        </Item>
        <Item label="Priority">{ACTION_PRIORITY_LABEL[task.priority]}</Item>
        <Item label="Raised">
          {taskLongDate(nzDateOf(task.createdAt))}
          {task.createdByName && <span className="text-charcoal/70"> by {task.createdByName}</span>}
        </Item>
        {done && (
          <Item label="Completed">
            {task.completionDate ? taskLongDate(task.completionDate) : "Date not recorded"}
            {task.completedByName && <span className="text-charcoal/70"> by {task.completedByName}</span>}
          </Item>
        )}
      </dl>
    </div>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-charcoal/50">{label}</dt>
      <dd className="mt-1 text-charcoal">{children}</dd>
    </div>
  );
}

function TaskActions({
  task,
  onEdit,
  onChanged,
}: {
  task: TaskRow;
  onEdit: (task: TaskRow) => void;
  onChanged: (task: TaskRow, change: TaskChange) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<TaskChange | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const done = task.status === "completed";

  async function run(change: TaskChange) {
    setBusy(change);
    setError(null);
    try {
      const res =
        change === "completed" ? await completeAction(task.id) : change === "reopened" ? await reopenAction(task.id) : await deleteAction(task.id);
      if (!res.success) {
        setError(res.error);
        return;
      }
      router.refresh();
      onChanged(task, change);
    } catch {
      setError("Something went wrong. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  if (confirmDelete) {
    return (
      <div className="flex flex-col gap-3" role="group" aria-label="Confirm removal">
        <p className="text-sm text-charcoal">
          Remove this task? It will disappear from Tasks and from criterion {task.criterion?.code ?? ""}. This can’t be undone.
        </p>
        <FormError message={error} />
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={() => setConfirmDelete(false)} disabled={busy !== null}>
            Keep task
          </button>
          <button type="button" className="btn-danger" onClick={() => run("deleted")} disabled={busy !== null}>
            {busy === "deleted" ? "Removing…" : "Remove task"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <FormError message={error} />
      <p aria-live="polite" className="sr-only">
        {busy === "completed" ? "Marking complete…" : busy === "reopened" ? "Reopening…" : ""}
      </p>
      {done ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-charcoal/70">Completed tasks stay here as a record.</p>
          <button type="button" className="btn-secondary" onClick={() => run("reopened")} disabled={busy !== null}>
            {busy === "reopened" ? "Reopening…" : "Reopen task"}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-primary flex-1 sm:flex-none" onClick={() => run("completed")} disabled={busy !== null}>
            {busy === "completed" ? "Saving…" : "Mark complete"}
          </button>
          <button type="button" className="btn-secondary" onClick={() => onEdit(task)} disabled={busy !== null}>
            Edit
          </button>
          <button
            type="button"
            className="btn-ghost ml-auto text-status-action"
            onClick={() => setConfirmDelete(true)}
            disabled={busy !== null}
          >
            Remove
          </button>
        </div>
      )}
    </div>
  );
}
