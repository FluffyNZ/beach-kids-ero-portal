"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { PlusIcon } from "@/components/icons";
import { TaskListRow } from "@/components/tasks/task-list";
import { TaskDetail, type TaskChange } from "@/components/tasks/task-detail";
import { TaskForm } from "@/components/tasks/task-form";
import { groupOpenTasks, sortCompletedTasks, taskTitle } from "@/lib/tasks/order";
import type { TaskRow } from "@/lib/tasks/types";

/**
 * "Follow-up tasks" on a criterion page. These are the same records as the
 * Tasks page (the `actions` table), using the same panel and server
 * actions, so completing a task here shows as completed there and the
 * other way round. Completing a task never changes the compliance status
 * shown above — that stays a separate, deliberate decision.
 */
export function ActionsPanel({
  criterion,
  tasks,
  todayNz,
}: {
  criterion: { id: string; code: string; title: string };
  tasks: TaskRow[];
  todayNz: string;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ task: TaskRow | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const open = useMemo(() => groupOpenTasks(tasks, todayNz).flatMap((g) => g.tasks), [tasks, todayNz]);
  const completed = useMemo(() => sortCompletedTasks(tasks), [tasks]);
  const selected = tasks.find((t) => t.id === openId) ?? null;
  const owners = useMemo(
    () => Array.from(new Set(tasks.map((t) => t.owner).filter((o): o is string => Boolean(o)))).sort(),
    [tasks]
  );

  const closeDetail = useCallback(() => setOpenId(null), []);
  const closeForm = useCallback(() => setForm(null), []);
  const onChanged = useCallback((task: TaskRow, change: TaskChange) => {
    const title = `“${taskTitle(task.description)}”`;
    if (change === "completed") setNotice(`${title} is complete. This criterion’s compliance status hasn’t changed.`);
    else if (change === "reopened") setNotice(`${title} is open again.`);
    else {
      setOpenId(null);
      setNotice(`${title} was removed.`);
    }
  }, []);
  const onEdit = useCallback((task: TaskRow) => {
    setOpenId(null);
    setForm({ task });
  }, []);
  const onSaved = useCallback((id: string, mode: "created" | "updated") => {
    setForm(null);
    setOpenId(id);
    setNotice(mode === "created" ? "Follow-up added. It’s also listed in Tasks." : "Changes saved.");
  }, []);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-charcoal/70">
        Follow-ups for this criterion also appear in{" "}
        <Link href="/actions" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
          Tasks
        </Link>
        . Completing one doesn’t change the compliance status above.
      </p>

      {notice && (
        <p role="status" className="rounded-xl border border-lilac-200 bg-lilac-50 px-3.5 py-2.5 text-sm text-charcoal">
          {notice}
        </p>
      )}

      {tasks.length === 0 ? (
        <p className="text-sm text-charcoal/70">No follow-ups raised for this criterion.</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-charcoal/10">
          {open.length > 0 && (
            <>
              <h3 className="border-b border-charcoal/10 bg-charcoal/[0.02] px-4 py-2 text-xs font-semibold uppercase tracking-wide text-charcoal/60">
                Open · {open.length}
              </h3>
              <ul className="divide-y divide-charcoal/10">
                {open.map((t) => (
                  <TaskListRow key={t.id} task={t} todayNz={todayNz} onOpen={setOpenId} showSource={false} />
                ))}
              </ul>
            </>
          )}
          {completed.length > 0 && (
            <>
              <h3
                className={`border-b border-charcoal/10 bg-charcoal/[0.02] px-4 py-2 text-xs font-semibold uppercase tracking-wide text-charcoal/60 ${
                  open.length > 0 ? "border-t" : ""
                }`}
              >
                Completed · {completed.length}
              </h3>
              <ul className="divide-y divide-charcoal/10">
                {completed.map((t) => (
                  <TaskListRow key={t.id} task={t} todayNz={todayNz} onOpen={setOpenId} showSource={false} />
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      <button type="button" className="btn-secondary self-start" onClick={() => setForm({ task: null })}>
        <PlusIcon className="h-4 w-4" />
        Add follow-up
      </button>

      <TaskDetail task={selected} todayNz={todayNz} onClose={closeDetail} onEdit={onEdit} onChanged={onChanged} context="criterion" />
      <TaskForm
        open={form !== null}
        onClose={closeForm}
        onSaved={onSaved}
        task={form?.task ?? null}
        criterion={criterion}
        ownerSuggestions={owners}
      />
    </div>
  );
}
