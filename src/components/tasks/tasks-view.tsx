"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
import { QuickCapture } from "./quick-capture";
import { TaskInbox } from "./task-inbox";
import { QuickTaskDetail, type QuickChange } from "./quick-task-detail";
import { completeAction, reopenAction } from "@/lib/actions/actions";
import { inboxTasks, organisedTasks } from "@/lib/tasks/quick";
import type { CriterionOption, TaskOrganiseOptions, TaskRow, TaskView } from "@/lib/tasks/types";

type Notice = { message: string; criterionCode?: string | null; undo?: TaskRow; tone?: "error" };

export function TasksView({
  tasks: serverTasks,
  loadError,
  criterionOptions,
  todayNz,
  view,
  initialOpenId,
  initialAdd,
  organiseOptions,
}: {
  tasks: TaskRow[];
  organiseOptions: TaskOrganiseOptions;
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
  // Changes made on this screen show straight away; the next refresh from the server replaces them.
  const [overrides, setOverrides] = useState<Record<string, TaskRow | null>>({});
  const [pending, setPending] = useState<Set<string>>(new Set());
  useEffect(() => setOverrides({}), [serverTasks]);
  const tasks = useMemo(() => {
    const seen = new Set<string>();
    const list: TaskRow[] = [];
    for (const t of serverTasks) {
      seen.add(t.id);
      const o = overrides[t.id];
      if (o === null) continue;
      list.push(o ?? t);
    }
    for (const [id, o] of Object.entries(overrides)) if (o && !seen.has(id)) list.unshift(o);
    return list;
  }, [serverTasks, overrides]);
  const put = useCallback((t: TaskRow | null, id?: string) => setOverrides((o) => ({ ...o, [id ?? t!.id]: t })), []);

  const inbox = useMemo(() => inboxTasks(tasks), [tasks]);
  const openGroups = useMemo(() => groupOpenTasks(organisedTasks(tasks), todayNz), [tasks, todayNz]);
  const completed = useMemo(() => sortCompletedTasks(tasks), [tasks]);
  const openCount = openGroups.reduce((n, g) => n + g.tasks.length, 0) + inbox.length;
  const organisedCount = openCount - inbox.length;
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

  const onQuickChanged = useCallback(
    (task: TaskRow, change: QuickChange) => {
      const title = `“${taskTitle(task.description)}”`;
      if (change === "deleted") {
        put(null, task.id);
        setOpenId(null);
        setNotice({ message: `${title} was removed.` });
        return;
      }
      if (change === "completed") put({ ...task, status: "completed", completionDate: todayNz });
      else if (change === "reopened") put({ ...task, status: "open", completionDate: null });
      else put(task);
      if (change === "completed") setNotice({ message: `${title} is complete.`, undo: task });
      else if (change === "moved") setNotice({ message: `${title} moved out of the Inbox. It’s still open in the task list.` });
      else if (change === "organised") setNotice({ message: `${title} is organised and out of the Inbox.` });
      else if (change === "reopened") setNotice({ message: `${title} is open again.` });
    },
    [put, todayNz]
  );

  // Ticking a task off straight from the Inbox, with Undo.
  const toggleFromInbox = useCallback(
    async (task: TaskRow) => {
      const title = `“${taskTitle(task.description)}”`;
      setPending((p) => new Set(p).add(task.id));
      put({ ...task, status: "completed", completionDate: todayNz });
      try {
        const res = await completeAction(task.id);
        if (!res.success) {
          put(task);
          setNotice({ message: res.error, tone: "error" });
          return;
        }
        setNotice({ message: `${title} is complete.`, undo: task });
        router.refresh();
      } catch {
        put(task);
        setNotice({ message: "That didn’t save — check your connection and try again.", tone: "error" });
      } finally {
        setPending((p) => {
          const n = new Set(p);
          n.delete(task.id);
          return n;
        });
      }
    },
    [put, router, todayNz]
  );

  const undo = useCallback(
    async (task: TaskRow) => {
      setNotice(null);
      put({ ...task, status: "open", completionDate: null });
      try {
        const res = await reopenAction(task.id);
        if (!res.success) {
          put({ ...task, status: "completed" });
          setNotice({ message: res.error, tone: "error" });
          return;
        }
        setNotice({ message: `“${taskTitle(task.description)}” is back${task.inInbox ? " in the Inbox" : " on the list"}.` });
        router.refresh();
      } catch {
        setNotice({ message: "Undo didn’t save — check your connection and try again.", tone: "error", undo: task });
      }
    },
    [put, router]
  );

  const onEdit = useCallback((task: TaskRow) => {
    setOpenId(null);
    setForm({ task });
  }, []);

  const onSaved = useCallback(
    (id: string, mode: "created" | "updated") => {
      setForm(null);
      setOpenId(id);
      setNotice({ message: mode === "created" ? "Task added." : "Changes saved." });
      if (mode === "created" && view === "completed") router.push(`/tasks?open=${id}`);
    },
    [router, view]
  );

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <PageHeader
        title="Tasks"
        description="Jot it down now, organise it later. ERO follow-ups stay linked to their criterion."
        actions={
          // On phones the capture box comes first; this button moves below the lists.
          <button type="button" className="btn-secondary hidden sm:inline-flex" onClick={() => setForm({ task: null })}>
            <PlusIcon className="h-4 w-4" />
            Add ERO follow-up
          </button>
        }
      />

      <QuickCapture
        autoFocus={!initialOpenId && !initialAdd}
        onSaved={(t) => {
          put(t);
          setNotice(null);
          router.refresh();
        }}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Task views" className="inline-flex rounded-xl border border-charcoal/10 bg-white p-1">
          {(
            [
              ["open", "Open", openCount, "/tasks"],
              ["completed", "Completed", completed.length, "/tasks?view=completed"],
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
        <div
          role={notice.tone === "error" ? "alert" : "status"}
          className={cn("flex flex-wrap items-start justify-between gap-3 rounded-xl px-4 py-3 text-sm text-charcoal", notice.tone === "error" ? "bg-status-actionBg" : "border border-lilac-200 bg-lilac-50")}
          data-task-notice
        >
          <p className="min-w-0 flex-1">{notice.message}</p>
          <div className="flex items-center gap-3">
            {notice.undo && (
              <button type="button" className="font-semibold text-lilac-700 underline-offset-4 hover:underline" onClick={() => undo(notice.undo!)} data-undo>
                Undo
              </button>
            )}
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
        <>
        <TaskInbox tasks={inbox} onOpen={setOpenId} onToggleComplete={toggleFromInbox} pendingIds={pending} />
        {organisedCount === 0 ? (
          <div className="card">
            <EmptyState
              tone="positive"
              title={inbox.length ? "Nothing else open" : "No open tasks"}
              description={
                <>
                  Tasks you move out of the Inbox, and ERO follow-ups, are listed here. Add a follow-up with <strong className="font-medium">Add ERO follow-up</strong>, or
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
        )}
        </>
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

      <button type="button" className="btn-secondary self-start sm:hidden" onClick={() => setForm({ task: null })}>
        <PlusIcon className="h-4 w-4" />
        Add ERO follow-up
      </button>

      <p className="text-sm text-charcoal/70" data-task-visibility>
        Tasks and their photos can be seen by everyone with an Earlydesk login ({organiseOptions.viewerCount}{" "}
        {organiseOptions.viewerCount === 1 ? "person" : "people"}). Task photos stay in Tasks — they never appear in Marketing.
      </p>

      <TaskDetail task={selected?.criterion ? selected : null} todayNz={todayNz} onClose={closeDetail} onEdit={onEdit} onChanged={onChanged} context="tasks" />
      <QuickTaskDetail task={selected && !selected.criterion ? selected : null} todayNz={todayNz} options={organiseOptions} onClose={closeDetail} onChanged={onQuickChanged} />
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
