"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { PlusIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { DUE_GROUP_LABEL, groupOpenTasks, sortCompletedTasks, taskTitle } from "@/lib/tasks/order";
import { TaskListRow } from "./task-list";
import { TaskDetail, type TaskChange } from "./task-detail";
import { TaskForm } from "./task-form";
import type { CriterionOption, TaskRow, TaskView } from "@/lib/tasks/types";

type Notice = { message: string; criterionCode?: string | null };

export function TasksView({
  tasks,
  loadError,
  criterionOptions,
  todayNz,
  view,
  initialOpenId,
  initialAdd,
}: {
  tasks: TaskRow[];
  loadError: string | null;
  criterionOptions: CriterionOption[];
  todayNz: string;
  view: TaskView;
  initialOpenId: string | null;
  initialAdd: boolean;
}) {
  const router = useRouter();
  const [openId, setOpenId] = useState<string | null>(initialOpenId);
  const [form, setForm] = useState<{ task: TaskRow | null } | null>(initialAdd ? { task: null } : null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const openGroups = useMemo(() => groupOpenTasks(tasks, todayNz), [tasks, todayNz]);
  const completed = useMemo(() => sortCompletedTasks(tasks), [tasks]);
  const openCount = openGroups.reduce((n, g) => n + g.tasks.length, 0);
  const overdueCount = openGroups.find((g) => g.group === "overdue")?.tasks.length ?? 0;
  const owners = useMemo(
    () => Array.from(new Set(tasks.map((t) => t.owner).filter((o): o is string => Boolean(o)))).sort(),
    [tasks]
  );

  const selected = tasks.find((t) => t.id === openId) ?? null;
  const closeDetail = useCallback(() => setOpenId(null), []);
  const closeForm = useCallback(() => setForm(null), []);

  const onChanged = useCallback((task: TaskRow, change: TaskChange) => {
    const title = `“${taskTitle(task.description)}”`;
    if (change === "completed") {
      setNotice({
        message: `${title} is complete. Criterion ${task.criterion?.code ?? ""}’s compliance status hasn’t changed — review it when you’re ready.`,
        criterionCode: task.criterion?.code,
      });
    } else if (change === "reopened") {
      setNotice({ message: `${title} is open again.` });
    } else {
      setOpenId(null);
      setNotice({ message: `${title} was removed.` });
    }
  }, []);

  const onEdit = useCallback((task: TaskRow) => {
    setOpenId(null);
    setForm({ task });
  }, []);

  const onSaved = useCallback(
    (id: string, mode: "created" | "updated") => {
      setForm(null);
      setOpenId(id);
      setNotice({ message: mode === "created" ? "Task added." : "Changes saved." });
      if (mode === "created" && view === "completed") router.push(`/actions?open=${id}`);
    },
    [router, view]
  );

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <PageHeader
        title="Tasks"
        description="ERO follow-ups only — each task is linked to the criterion it was raised against."
        actions={
          <button type="button" className="btn-primary" onClick={() => setForm({ task: null })}>
            <PlusIcon className="h-4 w-4" />
            Add ERO follow-up
          </button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Task views" className="inline-flex rounded-xl border border-charcoal/10 bg-white p-1">
          {(
            [
              ["open", "Open", openCount, "/actions"],
              ["completed", "Completed", completed.length, "/actions?view=completed"],
            ] as const
          ).map(([key, label, count, href]) => (
            <Link
              key={key}
              href={href}
              aria-current={view === key ? "page" : undefined}
              className={cn(
                "rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors",
                view === key ? "bg-lilac-100 text-charcoal" : "text-charcoal/70 hover:bg-charcoal/5 hover:text-charcoal"
              )}
            >
              {label} <span className={view === key ? "text-charcoal/70" : "text-charcoal/50"}>{count}</span>
            </Link>
          ))}
        </nav>
        {view === "open" && overdueCount > 0 && (
          <p className="text-sm font-medium text-status-action">
            {overdueCount} overdue
          </p>
        )}
      </div>

      {notice && (
        <div role="status" className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-lilac-200 bg-lilac-50 px-4 py-3 text-sm text-charcoal">
          <p className="min-w-0 flex-1">{notice.message}</p>
          <div className="flex items-center gap-3">
            {notice.criterionCode && (
              <Link href={`/checklist/${notice.criterionCode}`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                Go to {notice.criterionCode}
              </Link>
            )}
            <button type="button" className="text-charcoal/70 hover:text-charcoal" onClick={() => setNotice(null)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {loadError ? (
        <div role="alert" className="card px-5 py-4 text-sm text-charcoal">
          {loadError}
        </div>
      ) : view === "open" ? (
        openCount === 0 ? (
          <div className="card">
            <EmptyState
              tone="positive"
              title="No open tasks"
              description={
                <>
                  Follow-ups are raised against an ERO criterion. Use <strong className="font-medium">Add ERO follow-up</strong>, or add one
                  from any criterion in the <Link href="/checklist" className="font-medium text-lilac-700 underline-offset-4 hover:underline">ERO Checklist</Link>.
                </>
              }
            />
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {openGroups.map(({ group, tasks: groupTasks }) => (
              <section key={group} aria-labelledby={`tasks-${group}`} className="card overflow-hidden">
                <h2
                  id={`tasks-${group}`}
                  className={cn(
                    "border-b border-charcoal/10 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide sm:px-5",
                    group === "overdue" ? "bg-status-actionBg text-status-action" : "bg-charcoal/[0.02] text-charcoal/60"
                  )}
                >
                  {DUE_GROUP_LABEL[group]} <span className="font-normal">· {groupTasks.length}</span>
                </h2>
                <ul className="divide-y divide-charcoal/10">
                  {groupTasks.map((t) => (
                    <TaskListRow key={t.id} task={t} todayNz={todayNz} onOpen={setOpenId} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )
      ) : completed.length === 0 ? (
        <div className="card">
          <EmptyState title="No completed tasks yet" description="Tasks you mark complete are kept here as a record." />
        </div>
      ) : (
        <section aria-label="Completed tasks" className="card overflow-hidden">
          <ul className="divide-y divide-charcoal/10">
            {completed.map((t) => (
              <TaskListRow key={t.id} task={t} todayNz={todayNz} onOpen={setOpenId} />
            ))}
          </ul>
        </section>
      )}

      {!loadError && !(view === "open" && openCount === 0) && (
      <p className="text-sm text-charcoal/70">
        Every task here is a follow-up on an ERO criterion. You can also add one from the criterion itself in the{" "}
        <Link href="/checklist" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
          ERO Checklist
        </Link>
        .
      </p>
      )}

      <TaskDetail task={selected} todayNz={todayNz} onClose={closeDetail} onEdit={onEdit} onChanged={onChanged} context="tasks" />
      <TaskForm
        open={form !== null}
        onClose={closeForm}
        onSaved={onSaved}
        task={form?.task ?? null}
        criterionOptions={criterionOptions}
        ownerSuggestions={owners}
      />
    </div>
  );
}
